import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn()}}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:vi.fn()}}));
vi.mock('../../models/OrganizationAffiliation.model.js',()=>({default:{getActiveAgencyIdForOrganization:vi.fn()}}));
vi.mock('../../models/AgencySchool.model.js',()=>({default:{getActiveAgencyIdForSchool:vi.fn()}}));
vi.mock('../clientSessionBookingRollout.service.js',()=>({clientSessionBookingAccess:vi.fn(async()=>({enabled:true}))}));
vi.mock('../appointment.service.js',()=>({updateAppointment:vi.fn()}));
import database from '../../config/database.js';
import Agency from '../../models/Agency.model.js';
import User from '../../models/User.model.js';
import OrganizationAffiliation from '../../models/OrganizationAffiliation.model.js';
import {schoolTransitionAccess,schoolTransitionDate,schoolTransitionSchemaError,schoolAgendaLinkContext,requireSchoolTransitionSchema,annotateSchoolSlotLinks,saveSchoolTransition,linkSchoolAppointment} from '../schoolAppointmentTransition.service.js';
import {clientSessionBookingAccess} from '../clientSessionBookingRollout.service.js';
import {createSchoolSoftScheduleCalendar} from '../schoolSoftScheduleCalendar.service.js';
const trigger={EVENT_MANIPULATION:'UPDATE',ACTION_TIMING:'BEFORE',EVENT_OBJECT_TABLE:'soft_schedule_slots',ACTION_STATEMENT:'UPDATE school_schedule_appointment_links SET slot_id=NULL WHERE slot_id=OLD.id AND (NOT (OLD.client_id <=> NEW.client_id) OR OLD.school_organization_id<>NEW.school_organization_id OR OLD.provider_user_id<>NEW.provider_user_id OR OLD.weekday<>NEW.weekday)'};
beforeEach(()=>{
 vi.clearAllMocks();database.execute.mockResolvedValue([[{id:1}]]);clientSessionBookingAccess.mockResolvedValue({enabled:true});
 Agency.findById.mockImplementation(async id=>id===451?{id,organization_type:'school',name:'Synthetic school'}:{id,timezone:'America/Denver'});
 OrganizationAffiliation.getActiveAgencyIdForOrganization.mockResolvedValue(450);User.getAgencies.mockResolvedValue([{id:450}]);
});
it('restricts setup to practice scheduling staff and school edits to a directly affiliated school account',async()=>{
 await expect(schoolTransitionAccess({actor:{id:12,role:'school_staff'},schoolId:451,providerId:7,manage:true})).rejects.toMatchObject({status:403});
 await expect(schoolTransitionAccess({actor:{id:12,role:'school_staff'},schoolId:451,providerId:7})).rejects.toMatchObject({status:403});
 User.getAgencies.mockResolvedValue([{id:451}]);
 expect(await schoolTransitionAccess({actor:{id:12,role:'school_staff'},schoolId:451,providerId:7})).toMatchObject({agencyId:450,schoolId:451,canManage:false,canMove:true});
 await expect(schoolTransitionAccess({actor:{id:12,role:'school_staff'},schoolId:999,providerId:7})).rejects.toMatchObject({status:404});
});
it('prevents another provider or an unrelated practice from changing school appointments',async()=>{
 await expect(schoolTransitionAccess({actor:{id:8,role:'provider'},schoolId:451,providerId:7})).rejects.toMatchObject({status:403});
 User.getAgencies.mockResolvedValue([{id:999}]);
 await expect(schoolTransitionAccess({actor:{id:99,role:'admin'},schoolId:451,providerId:7,manage:true})).rejects.toMatchObject({status:403});
});
it('does not activate anything when a migration is missing and validates real dates',()=>{
 for(const value of ['2026-02-30','invalid','2026-13-10'])expect(()=>schoolTransitionDate(value)).toThrow('valid date');
 expect(schoolTransitionSchemaError({code:'ER_NO_SUCH_TABLE',message:"Table 'x.school_schedule_transitions' doesn't exist"})).toMatchObject({status:503,message:expect.stringContaining('1786')});
 const unrelated={code:'ER_NO_SUCH_TABLE',message:'another table'};expect(schoolTransitionSchemaError(unrelated)).toBe(unrelated);
});
it('automatically chooses a stable standing place when the same client has duplicate planning entries',async()=>{
 database.execute.mockImplementation(async sql=>sql.includes('information_schema.TRIGGERS')?[[trigger]]:sql.includes('LIMIT 0')?[[]]:sql.includes('FROM school_schedule_transitions')?[[{effective_date:'2026-11-01',revision:1}]]:sql.includes('SELECT c.id,c.service_day')?[[{id:1}]]:sql.includes('SELECT day_of_week,slots_total')?[[{day_of_week:'Monday',slots_total:6}]]:sql.includes('SELECT service_day')?[[]]:[[{id:1,weekday:'Monday',client_id:1},{id:2,weekday:'Monday',client_id:1}]]);
 await expect(schoolAgendaLinkContext({db:database,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2026-11-16'})).resolves.toMatchObject({slotId:1,needsAssignment:false});
});
function pendingProviderDb() {
 return {beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async sql=>{
  if(sql.includes('information_schema.TRIGGERS'))return [[trigger]];
  if(sql.includes('LIMIT 0'))return [[]];
  if(sql.includes('FROM school_schedule_transitions'))return [[{effective_date:'2026-11-01',revision:1}]];
  if(sql.includes('MIN(a.start_at)'))return [[{first_start:null}]];
  if(sql.includes('FROM appointments a'))return [[{id:100,provider_user_id:7,school_organization_id:451,start_at:'2026-11-16 16:00:00',source_timezone:'America/Denver'}]];
  if(sql.includes('FROM appointment_participants'))return [[{client_id:1}]];
  if(sql.includes('SELECT c.id,c.service_day'))return [[{id:1}]];
  if(sql.includes('SELECT day_of_week,slots_total'))return [[{day_of_week:'Monday',slots_total:6}]];
  if(sql.includes('SELECT service_day'))return [[]];
  if(sql.includes('SELECT psa.day_of_week'))return [[{weekday:'Monday',total:6,used:2}]];
  if(sql.includes('FROM soft_schedule_slots'))return [[{id:11,weekday:'Monday',client_id:1}]];
  if(sql.includes('FROM school_schedule_appointment_links'))return [[]];
  return [{affectedRows:1}];
 })};
}
it('allows staff to save a school handoff date without activating the provider account',async()=>{
 const db=pendingProviderDb();
 clientSessionBookingAccess.mockImplementation(async(_aid,_pid,_db,{actorUserId}={})=>({enabled:actorUserId===9,reason:'Provider transition pending'}));
 const context={agencyId:2,schoolId:451,providerId:7,timeZone:'America/Denver'};
 const input={effectiveDate:'2026-11-16',reviewed:true,revision:1};
 await expect(saveSchoolTransition({context,actorUserId:9,input,dbPool:{getConnection:async()=>db}})).resolves.toMatchObject({revision:2});
 expect(db.commit).toHaveBeenCalledOnce();
 expect(db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO school_schedule_transitions'))[1]).toEqual([2,451,7,'2026-11-16',9,9]);
 await expect(saveSchoolTransition({context,actorUserId:7,input,dbPool:{getConnection:async()=>db}})).rejects.toThrow('Provider transition pending');
 expect(db.rollback).toHaveBeenCalledOnce();
});
it('retains staff access and attribution when linking a booked appointment to its school slot',async()=>{
 const db=pendingProviderDb();
 clientSessionBookingAccess.mockImplementation(async(_aid,_pid,_db,{actorUserId}={})=>({enabled:actorUserId===9,reason:'Provider transition pending'}));
 const input={db,agencyId:2,schoolId:451,slotId:11,appointmentId:100};
 await expect(linkSchoolAppointment({...input,actorUserId:9})).resolves.toMatchObject({appointmentId:100,slotId:11,alreadyLinked:false});
 const writes=db.execute.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO school_schedule_appointment_links'));
 expect(writes).toHaveLength(1);expect(writes[0][1]).toEqual([100,11,'Monday',2,451,7,1,null,9]);
 await expect(linkSchoolAppointment({...input,actorUserId:7})).rejects.toThrow('Provider transition pending');
 await expect(linkSchoolAppointment(input)).rejects.toThrow('Provider transition pending');
 expect(db.execute.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO school_schedule_appointment_links'))).toHaveLength(1);
});
it('requires both table columns and the reviewed safety trigger before transition activation',async()=>{
 database.execute.mockResolvedValue([[]]);await expect(requireSchoolTransitionSchema({db:database})).rejects.toMatchObject({status:503});
 database.execute.mockImplementation(async sql=>sql.includes('information_schema.TRIGGERS')?[[{...trigger,ACTION_STATEMENT:'SET @unsafe=1'}]]:[[]]);
 await expect(requireSchoolTransitionSchema({db:database})).rejects.toMatchObject({status:503});
 database.execute.mockImplementation(async sql=>sql.includes('information_schema.TRIGGERS')?[[trigger]]:[[]]);expect(await requireSchoolTransitionSchema({db:database})).toBe(true);
});
it('leaves legacy nontransition planning and reads available when migration 1786 is absent',async()=>{
 const missing=Object.assign(new Error("Table 'test.school_schedule_transitions' doesn't exist"),{code:'ER_NO_SUCH_TABLE'});
 const legacyDb={execute:vi.fn(async()=>{throw missing;})},slots=[{id:1,client_id:2,start_time:null,end_time:null}];
 expect(await annotateSchoolSlotLinks({schoolId:451,providerId:7,slots,db:legacyDb})).toEqual(slots);
 const roster={list:vi.fn(async()=>[{client_id:2,school_id:451,slots:[]}])},history={list:vi.fn(async()=>[])};
 const service=createSchoolSoftScheduleCalendar({database:legacyDb,roster,history});
 expect((await service.list({agencyId:450,providerId:7,startDate:'2026-11-16',endDate:'2026-11-17',timeZone:'America/Denver',appointments:[]}))[0]).toMatchObject({clientId:2,slots:[]});
});
it('hides every transitioned school calendar placeholder while preserving other schools and historical planning',async()=>{
 const database={execute:vi.fn(async()=>[[{provider_user_id:7,school_organization_id:451,effective_date:'2026-11-16',slot_id:10,client_id:1}]])};
 const rows=[{provider_id:7,client_id:1,school_id:451,slots:[{id:10,startTime:'09:00:00',endTime:'10:00:00'},{id:11,startTime:'11:00:00',endTime:'12:00:00'}]},
  {provider_id:7,client_id:2,school_id:451,slots:[]},{provider_id:7,client_id:1,school_id:452,slots:[{id:20,startTime:'13:00:00',endTime:'14:00:00'}]}];
 const roster={readMany:vi.fn(async()=>rows)},history={list:vi.fn(async()=>[])};
 const service=createSchoolSoftScheduleCalendar({database,roster,history});
 const result=await service.listMany({agencyId:450,providerIds:[7],startDate:'2026-11-16',endDate:'2026-11-17',timeZone:'America/Denver',appointments:[]});
 expect(result.some(row=>row.schoolId===451)).toBe(false);
 expect(result.find(row=>row.schoolId===452).slots[0].id).toBe(20);
 const prior=await service.listMany({agencyId:450,providerIds:[7],startDate:'2026-11-09',endDate:'2026-11-10',timeZone:'America/Denver',appointments:[]});
 expect(prior.find(row=>row.schoolId===451&&row.clientId===1).slots.map(slot=>slot.id)).toEqual([10,11]);
});
it('does not resurrect an old planning time after a linked appointment changes weekday or is canceled',async()=>{
 const database={execute:vi.fn(async()=>[[{provider_user_id:7,school_organization_id:451,effective_date:'2026-11-01',slot_id:10,client_id:1}]])};
 const roster={list:vi.fn(async()=>[{client_id:1,school_id:451,slots:[{id:10,startTime:'09:00:00',endTime:'10:00:00'}]}])},history={list:vi.fn(async()=>[])};
 const service=createSchoolSoftScheduleCalendar({database,roster,history});
 expect(await service.list({agencyId:450,providerId:7,startDate:'2026-11-16',endDate:'2026-11-17',timeZone:'America/Denver',appointments:[]})).toEqual([]);
});

it('prefers an exact planning time but lets the actual appointment replace a different old time',async()=>{
 const db=pendingProviderDb();const execute=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.includes('FROM soft_schedule_slots')?[[
  {id:11,weekday:'Monday',client_id:1,start_time:'08:00:00',end_time:'09:00:00',slot_index:1},
  {id:12,weekday:'Monday',client_id:1,start_time:'10:00:00',end_time:'10:45:00',slot_index:2}]]:execute(sql,args));
 const input={db,agencyId:2,schoolId:451,providerId:7,clientId:1,date:'2026-11-16',actorUserId:9};
 expect(await schoolAgendaLinkContext({...input,startTime:'10:00',endTime:'10:45'})).toMatchObject({slotId:12,needsAssignment:false});
 expect(await schoolAgendaLinkContext({...input,startTime:'13:00',endTime:'13:45'})).toMatchObject({slotId:11,needsAssignment:false});
});
it('reserves one empty standing place from a booked school appointment without changing its actual time',async()=>{
 const db=pendingProviderDb();const execute=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.includes('FROM soft_schedule_slots')?[[{id:11,weekday:'Monday',client_id:null,start_time:null,end_time:null}]]:execute(sql,args));
 await expect(linkSchoolAppointment({db,agencyId:2,schoolId:451,appointmentId:100,actorUserId:9})).resolves.toMatchObject({slotId:11});
 const claim=db.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE soft_schedule_slots'));
 expect(claim[1]).toEqual([1,9,11,451,7]);
 expect(db.execute.mock.calls.some(([sql])=>sql.includes("'school_day_place'"))).toBe(true);
 expect(db.execute.mock.calls.some(([sql])=>/UPDATE appointments/.test(sql))).toBe(false);
});
it('holds a different standing weekday for review but does not require a legacy grid row',async()=>{
 const db=pendingProviderDb();const execute=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.includes('FROM soft_schedule_slots')?[[{id:11,weekday:'Tuesday',client_id:1},{id:12,weekday:'Monday',client_id:null}]]:execute(sql,args));
 const input={db,agencyId:2,schoolId:451,providerId:7,clientId:1,date:'2026-11-16',actorUserId:9};
 await expect(schoolAgendaLinkContext(input)).rejects.toThrow('standing place on another school day');
 db.execute.mockImplementation(async(sql,args)=>sql.includes('FROM soft_schedule_slots')?[[]]:execute(sql,args));
 await expect(schoolAgendaLinkContext(input)).resolves.toMatchObject({slotId:null,planningWeekday:'Monday',needsAssignment:true});
 expect(db.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
});

it('does not redraw transitioned cancellation placeholders, and leaves historical evidence and capacity data on file',async()=>{
 const database={execute:vi.fn(async()=>[[{provider_user_id:7,school_organization_id:451,effective_date:'2026-11-16'}]])};
 const history={list:vi.fn(async()=>[{providerId:7,clientId:1,schoolId:451,date:'2026-11-16'},{providerId:7,clientId:1,schoolId:451,date:'2026-11-09'}])};
 const roster={readMany:vi.fn(async()=>[])};const service=createSchoolSoftScheduleCalendar({database,roster,history});
 const rows=await service.listMany({agencyId:450,providerIds:[7],startDate:'2026-11-09',endDate:'2026-11-17',timeZone:'America/Denver'});
 expect(rows.map(row=>row.date)).toEqual(['2026-11-09']);expect(rows[0].canceled).toBe(true);
 expect(database.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
