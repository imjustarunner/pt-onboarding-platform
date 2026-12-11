import {describe,it,expect} from 'vitest';
import {decorateSessionLocations,includeOfficeClientSessions,officeReservationCalendarRows,officeCoveredBySession,virtualSchoolOverlap,scheduleEventSignature} from '../scheduleLocationProjection.js';
import {dayScheduleEntries} from '../providerDaySchedule.js';
const school={assignmentId:7,schoolOrgId:451,agencyId:450,schoolName:'Cedar Grove',dayOfWeek:'Monday',startTime:'08:00',endTime:'15:00'};
const session={id:80,appointmentId:20,agencyId:450,clientId:5,kind:'PERSONAL_EVENT',description:'Client id: 5\nSchool: Cedar Grove',title:'School session',startAt:'2026-10-26T14:30:00Z',endAt:'2026-10-26T15:15:00Z'};
describe('location-aware session display',()=>{
 it('inherits the actual school and leaves its overall assignment unchanged',()=>{
  const rows=decorateSessionLocations([session],[school]);
  expect(rows[0]).toMatchObject({calendarLocationKind:'school',schoolName:'Cedar Grove',schoolOrganizationId:451,schoolAssignmentId:7});
  expect(school).toEqual(expect.objectContaining({startTime:'08:00',endTime:'15:00'}));
  const day=dayScheduleEntries({scheduleEvents:rows,schoolAssignments:[school]},'2026-10-26','America/Denver');
  expect(day).toHaveLength(2);expect(day.find(e=>e.type==='School').timeLabel).toBe('8:00 AM–3:00 PM');
  expect(day.find(e=>e.type==='Session').title).toContain('Cedar Grove');
 });
 it('does not claim unrelated virtual sessions or another agency as school visits',()=>{
  expect(decorateSessionLocations([{...session,description:'Client id: 5',title:'Virtual session'}],[school])[0].calendarLocationKind).toBeUndefined();
  expect(decorateSessionLocations([{...session,agencyId:8}],[school])[0].calendarLocationKind).toBeUndefined();
 });
 it('uses the timezone of the school assignment, including after DST changes',()=>{
  const after={...session,startAt:'2026-11-02T15:30:00Z',endAt:'2026-11-02T16:15:00Z'};
  expect(decorateSessionLocations([after],[school],[],'America/Denver')[0].calendarLocationKind).toBe('school');
 });
 it('shows a single appointment card for its room and session while keeping unrelated room reservations',()=>{
  const office={id:3,appointmentId:20,buildingId:4,buildingName:'Clinic',roomId:1,roomLabel:'101',startAt:session.startAt,endAt:session.endAt};
  const virtual={...session,description:'Client id: 5'};
  expect(officeCoveredBySession(office,[virtual])).toBe(true);
  expect(officeCoveredBySession({...office,appointmentId:21},[virtual])).toBe(false);
  expect(officeCoveredBySession(office,[{...virtual,status:'CANCELLED'}])).toBe(false);
  const day=dayScheduleEntries({scheduleEvents:[virtual],officeEvents:[office,{...office,id:4,appointmentId:21}]},'2026-10-26','America/Denver');
  expect(day).toHaveLength(2);expect(day.find(item=>item.type==='Session').title).toContain('Clinic');
 });
 it('warns only for virtual hours overlapping the same tenant and weekday',()=>{
  expect(virtualSchoolOverlap([school],{agencyId:450,dayOfWeek:'Monday',startTime:'09:00',endTime:'10:00'})).toEqual([school]);
  expect(virtualSchoolOverlap([school],{agencyId:450,dayOfWeek:'Monday',startTime:'15:00',endTime:'16:00'})).toEqual([]);
  expect(virtualSchoolOverlap([school],{agencyId:8,dayOfWeek:'Monday',startTime:'09:00',endTime:'10:00'})).toEqual([]);
 });
 it('normalizes saved-event duplicate detection without an undefined wall-time helper',()=>{
  const normalize=value=>new Date(value).toISOString();
  expect(scheduleEventSignature(session,normalize)).toBe(scheduleEventSignature({...session,startAt:'2026-10-26T14:30:00.000Z'},normalize));
 });
});

it('projects office client appointments even when room reservations are hidden',()=>{
 const office={id:18510,appointmentId:264,clientId:81,agencyId:377,startAt:'2026-11-26T22:00:00Z',endAt:'2026-11-26T23:00:00Z',buildingId:1,roomId:10,status:'BOOKED'};
 const rows=includeOfficeClientSessions([], [office,{...office,id:18511},{id:18512,roomId:10}]);
 expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({appointmentId:264,officeEventId:18510,kind:'PERSONAL_EVENT',title:'Client session'});
 expect(officeCoveredBySession(office,rows)).toBe(true);expect(includeOfficeClientSessions(rows,[office])).toHaveLength(1);
 expect(includeOfficeClientSessions([],[{...office,clientId:null}])).toEqual([]);
});

it('combines a legacy session with the same provider’s exact room reservation across agencies', () => {
  const office={id:9,providerId:7,assignedProviderId:7,roomId:10,buildingId:1,buildingName:'Windchime',roomNumber:10,agencyId:2,startAt:'2026-11-26T22:00:00Z',endAt:'2026-11-26T23:00:00Z'};
  const session={id:11,appointmentId:119,clientId:42,providerId:7,roomId:10,officeLocationId:1,agencyId:3,modality:'IN_PERSON',startAt:office.startAt,endAt:office.endAt};
  const [decorated]=decorateSessionLocations([session],[],[office]);
  expect(decorated.locationLabel).toBe('Windchime · Office #10'); expect(decorated.officeEventId).toBe(9);
  expect(officeCoveredBySession(office,[decorated])).toBe(true);
  expect(officeCoveredBySession({...office,providerId:8,assignedProviderId:8},[session])).toBe(false);
  expect(officeCoveredBySession({...office,roomId:11},[session])).toBe(false);
});

it('keeps a canceled client session separate from the office kept for that time', () => {
  const canceledVisit = {
    ...session, id: 19, buildingId: 2, roomId: 10, status: 'CANCELLED',
    appointmentStatus: 'canceled_by_provider',
    appointmentStartAt: session.startAt, appointmentEndAt: session.endAt
  };
  const keptOffice = { id: 20, buildingId: 2, roomId: 10, status: 'BOOKED', startAt: session.startAt, endAt: session.endAt };
  const rows = includeOfficeClientSessions([], [keptOffice, canceledVisit]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ appointmentId: session.appointmentId, appointmentStatus: 'canceled_by_provider' });
  expect(officeCoveredBySession(keptOffice, rows)).toBe(false);
});

it('does not treat a 5–7 room reservation as fully covered by a 5:15–6:15 appointment',()=>{
 const office={id:45,appointmentId:821,clientId:81,assignedProviderId:7,bookedProviderId:7,buildingId:8,roomId:10,startAt:'2026-12-10T00:00:00Z',endAt:'2026-12-10T02:00:00Z'};
 const visit={kind:'PERSONAL_EVENT',appointmentId:821,clientId:81,providerId:7,officeLocationId:8,roomId:10,startAt:'2026-12-10T00:15:00Z',endAt:'2026-12-10T01:15:00Z',modality:'IN_PERSON'};
 expect(officeCoveredBySession(office,[visit])).toBe(false);
});

const reservedRoom={id:45,appointmentId:821,clientId:81,clientName:'Synthetic client',assignedProviderId:7,bookedProviderId:7,buildingId:8,roomId:10,startAt:'2026-12-10T00:00:00Z',endAt:'2026-12-10T02:00:00Z',status:'BOOKED',slotState:'ASSIGNED_BOOKED'};
const exactVisit={kind:'PERSONAL_EVENT',appointmentId:821,officeEventId:45,clientId:81,providerId:7,officeLocationId:8,roomId:10,startAt:'2026-12-10T00:15:00Z',endAt:'2026-12-10T01:15:00Z',modality:'IN_PERSON'};
it('draws only the unused room edges as provider reservations without changing the appointment or reservation',()=>{
 const original=JSON.stringify(reservedRoom),visit=JSON.stringify(exactVisit);
 const rows=officeReservationCalendarRows([reservedRoom],[exactVisit]);
 expect(rows.map(row=>[row.startAt,row.endAt])).toEqual([
  ['2026-12-10T00:00:00.000Z','2026-12-10T00:15:00.000Z'],['2026-12-10T01:15:00.000Z','2026-12-10T02:00:00.000Z']
 ]);
 for(const row of rows)expect(row).toMatchObject({slotState:'ASSIGNED_AVAILABLE',roomOccupancy:'reserved',officeGapBlocked:true,calendarOfficeBuffer:true,appointmentId:null,clientId:null,clientName:null,assignedProviderId:7});
 expect(JSON.stringify(reservedRoom)).toBe(original);expect(JSON.stringify(exactVisit)).toBe(visit);
});
it('keeps the room edges visible when a quarter-hour appointment spans two hourly room records',()=>{
 const rows=officeReservationCalendarRows([
  {...reservedRoom,endAt:'2026-12-10T01:00:00Z'},
  {...reservedRoom,id:46,appointmentId:null,clientId:null,startAt:'2026-12-10T01:00:00Z'}
 ],[exactVisit]);
 expect(rows).toHaveLength(2);expect(rows[0].endAt).toBe('2026-12-10T00:15:00.000Z');expect(rows[1].startAt).toBe('2026-12-10T01:15:00.000Z');
});
it('does not infer room use from a canceled visit, virtual visit, borrowed room or unrelated provider',()=>{
 for(const visit of [{...exactVisit,status:'CANCELLED'},{...exactVisit,modality:'TELEHEALTH'},{...exactVisit,appointmentId:999,officeEventId:99,providerId:9}])expect(officeReservationCalendarRows([reservedRoom],[visit])).toEqual([reservedRoom]);
 expect(officeReservationCalendarRows([{...reservedRoom,borrowedAway:true}],[exactVisit])).toEqual([{...reservedRoom,borrowedAway:true}]);
});
it('keeps a long unused assignment unconfirmed rather than marking it vacant or assigning it to a client',()=>{
 const [before]=officeReservationCalendarRows([{...reservedRoom,startAt:'2026-12-09T15:00:00Z'}],[exactVisit]);
 expect(before).toMatchObject({slotState:'ASSIGNED_AVAILABLE',roomOccupancy:'reserved',officeGapBlocked:false,clientId:null});
});

it('preserves an explicit vacancy decision when drawing a room’s unused edges',()=>{
 const rows=officeReservationCalendarRows([{...reservedRoom,roomOccupancy:'vacant'}],[exactVisit]);
 expect(rows).toHaveLength(2);for(const row of rows)expect(row).toMatchObject({roomOccupancy:'vacant',officeGapBlocked:false,appointmentId:null,clientId:null});
});

it('keeps the day list’s client time distinct from its before-and-after office assignments',()=>{
 const result=dayScheduleEntries({officeEvents:[{...reservedRoom,agencyId:2,appointmentStartAt:exactVisit.startAt,appointmentEndAt:exactVisit.endAt}],scheduleEvents:[{...exactVisit,agencyId:2}]},'2026-12-09','America/Denver');
 expect(result).toHaveLength(3);
 expect(result.filter(row=>row.type==='Session')).toHaveLength(1);
 expect(result.find(row=>row.type==='Session').timeLabel).toBe('5:15 PM–6:15 PM');
 expect(result.filter(row=>row.type==='Office assigned').map(row=>row.timeLabel)).toEqual(['5:00 PM–5:15 PM','6:15 PM–7:00 PM']);
 expect(result.filter(row=>row.type==='Office assigned').every(row=>row.serviceCode==='' && row.title==='Assigned available · Reserved for provider')).toBe(true);
});

it('shows a saved occupied room segment as a reservation even after its neighboring appointment moves', () => {
 const row = { ...reservedRoom, id: 46, appointmentId: null, clientId: null,
   roomReservationSegment: true, roomOccupancy: 'occupied',
   startAt: '2026-12-10T01:15:00Z', endAt: '2026-12-10T02:00:00Z' };
 expect(officeReservationCalendarRows([row])).toEqual([
   { ...row, slotState: 'ASSIGNED_AVAILABLE', calendarOfficeBuffer: true }
 ]);
});
